import org.junit.platform.launcher.*; import org.junit.platform.launcher.core.*; import org.junit.platform.engine.*; import org.junit.platform.engine.discovery.DiscoverySelectors;
import java.util.*; import java.io.*;
/** RunTests OUT CLASS...: writes one line per test to OUT: ok|FAIL|skip name : message */
public class RunTests { public static void main(String[] a) throws Exception {
  PrintStream out = new PrintStream(new FileOutputStream(a[0]), true);
  var sel = new ArrayList<DiscoverySelector>(); for (int i = 1; i < a.length; i++) sel.add(DiscoverySelectors.selectClass(a[i]));
  LauncherFactory.create().execute(LauncherDiscoveryRequestBuilder.request().selectors(sel).build(), new TestExecutionListener() {
    String n(TestIdentifier t) { return t.getUniqueId().replaceAll("\\[engine:[^]]*\\]/|\\[test-template-invocation:|\\[class:|\\[method:|\\]", ""); }
    public void executionSkipped(TestIdentifier t, String r) { out.println("skip " + n(t)); }
    public void executionFinished(TestIdentifier t, TestExecutionResult r) { if (t.isTest() || r.getStatus() != TestExecutionResult.Status.SUCCESSFUL)
      out.println((r.getStatus() == TestExecutionResult.Status.SUCCESSFUL ? "ok " : "FAIL ") + n(t) + r.getThrowable().map(e -> " : " + String.valueOf(e).replace('\n', ' ')).orElse("")); } });
  out.close(); System.exit(0); } }
