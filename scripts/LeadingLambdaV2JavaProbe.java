import dev.oreslang.runtime.LinkedProgramRunner;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.PolyglotException;
import org.graalvm.polyglot.Source;
import java.io.ByteArrayOutputStream;
import java.nio.file.Path;
import java.util.Map;

class LeadingLambdaV2JavaProbe {
    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("one fixture required");
        Path path = Path.of(args[0]);
        // Validate separately from execution so an overflow can never count as
        // a compile-time rejection. This route does not publish a guest artifact.
        try {
            LinkedProgramRunner.validate(path, Map.of());
        } catch (IllegalArgumentException rejection) {
            System.out.println("REJECT");
            return;
        }
        var out = new ByteArrayOutputStream();
        var err = new ByteArrayOutputStream();
        String result;
        try (Context context = Context.newBuilder("ores").allowAllAccess(false)
                .out(out).err(err).build()) {
            Source source = Source.newBuilder("ores", path.toFile()).build();
            var entry = context.parse(source);
            try {
                var value = entry.execute();
                if (!value.fitsInLong()) throw new IllegalStateException("expected signed i64");
                result = "RETURN " + value.asLong();
            } catch (PolyglotException failure) {
                if (failure.getMessage() == null ||
                    !failure.getMessage().contains("ORES_I64_OVERFLOW") ||
                    failure.isCancelled() || failure.isExit() || failure.isSyntaxError())
                    throw failure;
                result = "OVERFLOW";
            }
        }
        if (out.size() != 0 || err.size() != 0)
            throw new IllegalStateException("unexpected guest output");
        System.out.println(result);
    }
}
