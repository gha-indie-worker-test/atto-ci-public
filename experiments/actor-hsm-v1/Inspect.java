import java.nio.file.*;
import dev.oreslang.parser.Parser;
class Inspect {
 public static void main(String[] args) throws Exception {
   var machines=Parser.inspectActorMachines(Files.readString(Path.of(args[0])));
   if(machines.size()!=1) throw new AssertionError("actor count");
   var m=machines.getFirst().machine();
   m.transitionTable();
   if(m.nodes().size()!=2 || !m.nodes().get(m.initial()).name().equals("Closed") ||
      m.nodes().get(m.initial()).transitions().size()!=1 ||
      !m.nodes().get(m.initial()).transitions().getFirst().event().equals("Open") ||
      !m.nodes().get(m.nodes().get(m.initial()).transitions().getFirst().target()).terminal())
      throw new AssertionError("graph");
   System.out.println("GRAPH_OK");
 }
}
