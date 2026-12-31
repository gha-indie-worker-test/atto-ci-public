import dev.oreslang.runtime.ExecutionProfile;
import dev.oreslang.runtime.IsolatePolicy;
import dev.oreslang.runtime.LinkedProgramRunner;
import java.io.ByteArrayOutputStream;
import java.nio.file.Path;
import java.util.Map;

class LeadingLambdaJavaProbe {
    public static void main(String[] paths) throws Exception {
        for (String path : paths) {
            var source = Path.of(path);
            try {
                LinkedProgramRunner.validate(source, Map.of());
            } catch (IllegalArgumentException rejection) {
                System.out.println(source.getFileName() + " REJECT");
                continue;
            }
            var stdout = new ByteArrayOutputStream();
            var stderr = new ByteArrayOutputStream();
            var result = LinkedProgramRunner.runWithExitStatus(
                    source, IsolatePolicy.developer(), ExecutionProfile.serverJit(), stdout, stderr);
            if (stdout.size() != 0 || stderr.size() != 0) {
                throw new IllegalStateException("unexpected guest output from " + source.getFileName());
            }
            System.out.println(source.getFileName() + " RUN " + result.exitStatus());
        }
    }
}
