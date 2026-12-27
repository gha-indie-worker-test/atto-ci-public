package dev.oreslang.compiler;
import java.nio.file.*;
import java.util.*;
public final class IdentityFixtureRunner {
 private static String dec(String s){byte[] b=Base64.getDecoder().decode(s);if(b.length%2!=0)throw new AssertionError("fixture");char[] c=new char[b.length/2];for(int i=0;i<c.length;i++)c[i]=(char)((b[2*i]&255)|((b[2*i+1]&255)<<8));return new String(c);}
 private static List<String> seq(String s){return s.equals("-")?List.of():Arrays.stream(s.split(",",-1)).map(IdentityFixtureRunner::dec).toList();}
 public static void main(String[] args)throws Exception{
  for(String line:Files.readAllLines(Path.of(args[0]))){String[] p=line.split("\t",-1);if(p.length!=9)throw new AssertionError("fixture");String actual;
   try{actual=HexFormat.of().formatHex(new IncrementalDeclarationId(dec(p[2]),dec(p[3]),dec(p[4]),seq(p[5]),dec(p[6]),dec(p[7]),seq(p[8])).canonical());}catch(IllegalArgumentException e){actual="ERR";}
   if(!(actual.equals("ERR")?"ERR":"OK").equals(p[1]))throw new AssertionError(p[0]+" unexpected acceptance");
   System.out.println(p[0]+"\t"+actual);
  }
 }
}
